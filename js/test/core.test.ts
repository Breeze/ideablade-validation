import { BehaviorSubject, Subject, delay, firstValueFrom, lastValueFrom, of, skip, take, toArray } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import {
  type EntityInfo,
  createEntityStore,
  type ModelValidationMetadataMap,
  RuleInfo,
  type RuleFilter,
  type RuleSource,
  SyncValidator,
  type Validator,
  type ValidatorFactory,
  ValidationConfigurationError,
  ValidationError,
  asyncValidator,
  createValidationService,
  entityStoreOf,
  resolveBound,
  syncValidator,
} from '../src/index.js';

const metadata: ModelValidationMetadataMap = {
  global: { rules: [{ validator: 'expression', id: 'HAS_ID', context: { expression: 'model.id != null', messageTemplate: 'Missing id' } }] },
  Person: {
    properties: {
      firstName: { displayName: 'First name', required: true, maxLength: 10 },
      email: { displayName: 'E-mail', rules: ['email'] },
      age: { rules: [{ validator: 'range', context: { minValue: 0, maxValue: 130 } }] },
      phone: { rules: [{ validator: 'phone', condition: 'model.country === "US"' }] },
    },
  },
  Employee: {
    extends: 'Person',
    rules: [
      {
        validator: 'expression',
        context: { expression: 'model.endDate == null || model.endDate > model.startDate', messageTemplate: 'End must follow start' },
      },
    ],
    properties: {
      employeeNo: { displayName: 'Employee #', rules: [{ group: 'hire', rules: ['required'] }] },
    },
  },
};

const validPerson = { id: 1, firstName: 'Ann', email: 'ann@example.com', age: 40, country: 'US', phone: '555-123-4567' };

describe('model type resolvers', () => {
  it('returns the first name a resolver returns, or undefined', () => {
    const service = createValidationService({
      modelTypeResolvers: [() => undefined, (m) => (m as { kind?: string }).kind, () => 'Fallback'],
    });
    expect(service.resolveModelType({ kind: 'Order' })).toBe('Order');
    expect(service.resolveModelType({})).toBe('Fallback');
    expect(createValidationService().resolveModelType({ kind: 'Order' })).toBeUndefined();
  });
});

describe('from: inheriting the rules of another property', () => {
  const base = {
    Customer: {
      rules: [{ validator: 'expression', context: { expression: 'false', messageTemplate: 'model rule' } }],
      properties: {
        email: { displayName: 'E-mail', required: true, rules: ['email'] },
        name: { displayName: 'Name', maxLength: 5 },
        phone: { required: true },
      },
    },
  };

  it('inherits the rules and displayName of the referenced property, not the other rules of its model', () => {
    const service = createValidationService({
      metadata: [base, { CustomerEdit: { properties: { email: { from: 'Customer' }, label: { from: 'Customer.name' } } } }],
    });
    const errors = service.validateModelSync({ email: 'nope', label: 'Too long' }, 'CustomerEdit');
    expect(errors.map((e) => e.errorMessage)).toEqual(['E-mail is not a valid email address', 'Name must be at most 5 characters']);
    expect(errors.map((e) => e.key)).toEqual(['email_email', 'maxLength_label']);
  });

  it('adds its own settings on top: a later displayName wins, a repeated shorthand runs once', () => {
    const service = createValidationService({
      metadata: [base, { CustomerEdit: { properties: { email: { from: 'Customer', displayName: 'Mail', required: true, maxLength: 3 } } } }],
    });
    expect(service.validateModelSync({ email: '' }, 'CustomerEdit').map((e) => e.errorMessage)).toEqual(['Mail is required']);
    expect(service.validateModelSync({ email: 'a@b.co' }, 'CustomerEdit').map((e) => e.errorMessage)).toEqual(['Mail must be at most 3 characters']);
  });

  it('adds its own rules after the inherited ones, including grouped and async rules', async () => {
    const service = createValidationService({
      metadata: [
        base,
        {
          CustomerEdit: {
            properties: {
              email: {
                from: 'Customer',
                rules: [
                  { validator: 'expression', context: { expression: "!value || value.endsWith('.com')", messageTemplate: '%displayName% must be a .com address' } },
                  { group: 'signup', rules: [{ validator: 'notTaken', async: true }] },
                ],
              },
            },
          },
        },
      ],
      validators: [asyncValidator('notTaken', async (v) => v !== 'taken@b.org', '%displayName% is taken')],
    });

    // Inherited first (email, then the required shorthand), then the own rules; all use the inherited displayName.
    expect(service.validationMetadata.getModelMetadata('CustomerEdit').getProperty('email')!.rules.map((r) => [r.validator, r.group ?? null])).toEqual([
      ['email', null],
      ['expression', null],
      ['notTaken', 'signup'],
      ['required', null],
    ]);
    expect(service.validateModelSync({ email: 'nope' }, 'CustomerEdit').map((e) => e.errorMessage)).toEqual([
      'E-mail is not a valid email address',
      'E-mail must be a .com address',
    ]);
    const all = await firstValueFrom(service.validateModelAsync({ email: 'taken@b.org' }, 'CustomerEdit'));
    expect(all.map((e) => [e.key, e.errorMessage])).toEqual([
      ['expression_email', 'E-mail must be a .com address'],
      ['notTaken_signup_email', 'E-mail is taken'],
    ]);

    // The extra rules belong to CustomerEdit only; the source property is unchanged.
    expect(service.validationMetadata.getModelMetadata('Customer').getProperty('email')!.rules.map((r) => r.validator)).toEqual(['email', 'required']);
  });

  it('follows chains, and reports cycles and unknown references', () => {
    const chained = createValidationService({
      metadata: [base, { A: { properties: { email: { from: 'Customer' } } }, B: { properties: { email: { from: 'A' } } } }],
    });
    expect(chained.validateModelSync({ email: '' }, 'B').map((e) => e.errorMessage)).toEqual(['E-mail is required']);

    const cyclic = createValidationService({ metadata: { A: { properties: { x: { from: 'B' } } }, B: { properties: { x: { from: 'A' } } } } });
    expect(() => cyclic.validateModelSync({}, 'A')).toThrow(/circular 'from'/);

    const unknown = createValidationService({ metadata: { A: { properties: { x: { from: 'Nope' } } } } });
    expect(() => unknown.validateModelSync({}, 'A')).toThrow(/no metadata and no rule source knows/);
  });

  it('asks the rule sources, registers their validators, and lets the metadata override their displayName', () => {
    const shout = { name: 'shout', fn: () => new SyncValidator('shout', undefined, (v) => v === String(v).toUpperCase(), { messageTemplate: '%displayName% must be upper case' }) };
    const source: RuleSource = {
      validators: [shout],
      getPropertyRules: (type, prop) => (type === 'Server' && prop === 'code' ? { displayName: 'Server code', rules: ['shout'] } : undefined),
    };
    const service = createValidationService({
      metadata: { Form: { properties: { code: { from: 'Server' }, label: { from: 'Server.code', displayName: 'Label' } } } },
      ruleSources: [source],
    });
    expect(service.validateModelSync({ code: 'abc', label: 'x' }, 'Form').map((e) => e.errorMessage)).toEqual([
      'Server code must be upper case',
      'Label must be upper case',
    ]);
  });
});

describe('a single model in a store', () => {
  const tagMetadata = { Tag: { properties: { name: { displayName: 'Name', rules: ['unique'] } } } };
  const tags = [{ kind: 'Tag', name: 'a' }, { kind: 'Tag', name: 'b' }];

  it("sees its siblings in the service's entity store, for either store shape", () => {
    const service = createValidationService({ metadata: tagMetadata });
    const infos = tags.map((entity) => ({ entityType: 'Tag', entity }));
    for (const entityStore of [
      createEntityStore({ entities: () => infos, changes: () => undefined }),
      { entities$: new BehaviorSubject(infos) },
    ]) {
      const scoped = service.createScope(entityStore);
      const duplicate = { kind: 'Tag', name: 'a' };
      expect(service.validateModelSync(duplicate, 'Tag')).toEqual([]); // the parent has no store
      expect(scoped.validateModelSync(duplicate, 'Tag').map((e) => e.errorMessage)).toEqual(['Name must be unique']);
      expect(scoped.validateModelSync(tags[0], 'Tag')).toEqual([]); // the model itself doesn't count
      // A form validates a view of the model: unique still knows it's the same model.
      const view = Object.create(tags[1], { name: { value: 'a' } });
      expect(scoped.validateModelSync(view, 'Tag', { context: { originalModel: tags[1] } }).map((e) => e.errorMessage)).toEqual([
        'Name must be unique',
      ]);
    }
  });

  it('reports changes of its entity store, and another store, to the forms', () => {
    const changes = new Subject<void>();
    const service = createValidationService({ metadata: tagMetadata, entityStore: createEntityStore({ entities: () => [], changes }) });
    const seen: unknown[] = [];
    const subscription = service.entityStoreChanged$.subscribe(() => seen.push('change'));
    changes.next();
    service.setEntityStore(createEntityStore({ entities: () => [], changes: () => undefined }));
    changes.next(); // the old store no longer counts
    expect(seen).toEqual(['change', 'change']);
    subscription.unsubscribe();
  });

  it('without a store, unique has nothing to compare against and passes', () => {
    const service = createValidationService({ metadata: tagMetadata });
    expect(service.validateModelSync({ kind: 'Tag', name: 'a' }, 'Tag')).toEqual([]);
  });
});

describe('ValidationService (sync)', () => {
  const service = createValidationService({ metadata });

  it('returns no errors for a valid model', () => {
    expect(service.validateModelSync(validPerson, 'Person')).toEqual([]);
  });

  it('runs property shorthand validators and formats messages', () => {
    const errors = service.validateModelSync({ ...validPerson, firstName: '' }, 'Person');
    expect(errors.map((e) => e.errorMessage)).toEqual(['First name is required']);
    expect(errors[0].key).toBe('required_firstName');
    expect(errors[0].id).toBe('REQUIRED');
    expect(errors[0].propertyNames).toEqual(['firstName']);
  });

  it('runs global rules for every model type, including unknown types', () => {
    expect(service.validateModelSync({}, 'Unknown').map((e) => e.id)).toEqual(['HAS_ID']);
  });

  it('honours validator conditions', () => {
    expect(service.validateModelSync({ ...validPerson, country: 'CA', phone: 'x' }, 'Person')).toEqual([]);
    expect(service.validateModelSync({ ...validPerson, phone: 'x' }, 'Person').map((e) => e.key)).toEqual(['phone_phone']);
  });

  it('inherits rules and properties through extends without duplicating global rules', () => {
    const errors = service.validateModelSync({ firstName: '', startDate: new Date(2024, 1, 1), endDate: new Date(2023, 1, 1) }, 'Employee');
    expect(errors.map((e) => e.errorMessage).sort()).toEqual(['Employee # is required', 'End must follow start', 'First name is required', 'Missing id']);
  });

  it('filters by group with a rule filter', () => {
    const employee = { ...validPerson, startDate: new Date() };
    expect(service.validateModelSync(employee, 'Employee')).toHaveLength(1); // grouped validators run by default
    const hireOnly = service.validateModelSync(employee, 'Employee', { ruleFilter: (rule) => rule.group === 'hire' });
    expect(hireOnly.map((e) => e.key)).toEqual(['required_hire_employeeNo']);
    const noGroups = service.validateModelSync(employee, 'Employee', { ruleFilter: (rule) => !rule.group });
    expect(noGroups).toEqual([]);
  });

  it('reports the group and rule an error came from', () => {
    const errors = service.validateModelSync({ ...validPerson, startDate: new Date(), firstName: '' }, 'Employee');
    const grouped = errors.find((e) => e.key === 'required_hire_employeeNo')!;
    expect(grouped.group).toBe('hire');
    expect(grouped.rule).toBe(grouped.validator.rule);
    expect(grouped.rule).toMatchObject({ validator: 'required', group: 'hire' });
    expect(grouped.rule!.property!.propertyName).toBe('employeeNo');
    expect(grouped.rule!.model.modelType).toBe('Employee');
    const ungrouped = errors.find((e) => e.key === 'required_firstName')!;
    expect(ungrouped.group).toBeUndefined();
    expect(ungrouped.rule!.validator).toBe('required');
    expect(errors.filter((e) => e.group === 'hire').map((e) => e.key)).toEqual(['required_hire_employeeNo']);
  });

  it('has no rule for an error from a validator called directly', () => {
    const validator = syncValidator('check', () => false).fn('direct');
    const error = validator.validate('x', { propertyName: 'code', modelType: 'Order', model: {} } as never) as ValidationError;
    expect(error.group).toBe('direct');
    expect(error.rule).toBeUndefined();
  });

  it('marks the rules from global, also for a model type that extends another, but not those it inherits', () => {
    // Internally a model type that extends another gets the global rules along with its parent's: check both keep their flag.
    const service = createValidationService({
      metadata: {
        global: { rules: ['g', { group: 'submit', rules: ['gSubmit'] }] },
        Parent: { rules: ['p'], properties: { name: { rules: ['n'] } } },
        Child: { extends: 'Parent', rules: ['c'] },
      },
      validators: ['g', 'gSubmit', 'p', 'n', 'c'].map((name) => syncValidator(name, () => true)),
    });
    const child = service.validationMetadata.getModelMetadata('Child');
    expect(child.rules.map((r) => [r.validator, r.isGlobal])).toEqual([
      ['g', true],
      ['gSubmit', true],
      ['p', false],
      ['c', false],
    ]);
    expect(child.getProperty('name')!.rules.map((r) => r.isGlobal)).toEqual([false]);
    const seen: string[] = [];
    service.validateModelSync({}, 'Child', { ruleFilter: (rule) => (rule.isGlobal && seen.push(rule.validator), rule.isGlobal) });
    expect(seen).toEqual(['g', 'gSubmit']);
  });

  it('gives the rule filter the model being validated, so shared global and inherited rules can be told apart', async () => {
    // The global HAS_ID rule and Person's firstName rule are the same rules for Person and Employee.
    const seen = new Set<string>();
    const ruleFilter: RuleFilter = ({ model }) => {
      seen.add(model.modelType);
      return model.modelType === 'Person';
    };
    const person = { firstName: '' };
    const employee = { firstName: '' };
    expect(service.validateModelSync(employee, 'Employee', { ruleFilter })).toEqual([]);
    const result = await firstValueFrom(
      service.validateEntityStoreOneTime(
        entityStoreOf([
          { entityType: 'Person', entity: person },
          { entityType: 'Employee', entity: employee },
        ]),
        { ruleFilter },
      ),
    );
    expect(result.validationErrors.length).toBeGreaterThan(0);
    expect(result.validationErrors.every((e) => e.model === person)).toBe(true);
    expect([...seen].sort()).toEqual(['Employee', 'Person']);
  });

  it('types what a rule filter gets as read-only, all the way down', () => {
    // Checked by the typecheck: each @ts-expect-error fails it if the write compiles. The config, context, owner and
    // method-result writes compile against the classes themselves; the rest the classes already make read-only.
    const writes: RuleFilter = (rule) => {
      const { property, model } = rule;
      // @ts-expect-error the rule's config
      rule.config.condition = 'false';
      // @ts-expect-error the rule's context
      rule.context!.messageTemplate = 'changed';
      // @ts-expect-error a property's configs
      property!.configs[0]!.displayName = 'changed';
      // @ts-expect-error the model's rules
      model.rules.push(rule);
      // @ts-expect-error a property reached through a method
      model.getProperty('firstName')!.configs[0]!.displayName = 'changed';
      // @ts-expect-error the whole metadata, with setMetadata
      model.owner.setMetadata({});
      // @ts-expect-error an array a method returns, mutable on the class
      model.getAsyncProperties().length = 0;
      // @ts-expect-error the parent's rules
      model.parent!.rules[0] = rule;
      // @ts-expect-error a validator the rule creates
      rule.getValidator().rule = undefined;
      return true;
    };
    // Reading still works, and the live metadata is what validation sees.
    const reads: RuleFilter = ({ validator, propertyNames, property, model }) =>
      !!validator && propertyNames?.length !== 0 && (property?.propertyName ?? '') !== 'x' && model.modelType !== '';
    expect(service.validateModelSync({ ...validPerson }, 'Person', { ruleFilter: reads })).toEqual([]);
    expect(typeof writes).toBe('function');
  });

  it('tells a property rule from a model-level one by its property', () => {
    const ruleFilter: RuleFilter = ({ property }) => property === undefined;
    const errors = service.validateModelSync({ firstName: '' }, 'Person', { ruleFilter });
    expect(errors.map((e) => e.errorMessage)).toEqual(['Missing id']);
  });

  it('gives model-level rules with an id a key of their own', () => {
    const s = createValidationService({
      metadata: {
        X: {
          rules: [
            { validator: 'expression', id: 'A_SET', context: { expression: '!!model.a' } },
            { validator: 'expression', id: 'B_SET', propertyNames: ['b'], context: { expression: '!!model.b' } },
            { group: 'submit', rules: [{ validator: 'expression', id: 'C_SET', context: { expression: '!!model.c' } }] },
            { validator: 'expression', context: { expression: '!!model.d' } },
          ],
          properties: { a: { required: true } },
        },
      },
    });
    const errors = s.validateModelSync({}, 'X');
    expect(errors.map((e) => [e.key, e.id])).toEqual([
      ['expression_A_SET', 'A_SET'],
      ['expression_B_SET', 'B_SET'],
      ['expression_submit_C_SET', 'C_SET'],
      ['expression', 'expression'],
      // Property rules keep `name[_group]_propertyName`, even with an id (`required` has the id REQUIRED).
      ['required_a', 'REQUIRED'],
    ]);
  });

  it('throws a configuration error for unknown validators', () => {
    const s = createValidationService({ metadata: { X: { rules: ['nope'] } } });
    expect(() => s.validateModelSync({}, 'X')).toThrow(ValidationConfigurationError);
  });

  it('throws a configuration error for failing conditions', () => {
    const s = createValidationService({ metadata: { X: { rules: [{ validator: 'required', condition: 'model.a.b' }] } } });
    expect(() => s.validateModelSync({}, 'X')).toThrow(/Condition 'model.a.b' failed/);
  });

  it('required: trim and allowEmptyString', () => {
    const s = createValidationService({
      metadata: {
        X: {
          properties: {
            plain: { rules: ['required'] },
            trimmed: { rules: [{ validator: 'required', context: { trim: true } }] },
            empty: { rules: [{ validator: 'required', context: { allowEmptyString: true } }] },
            both: { rules: [{ validator: 'required', context: { allowEmptyString: true, trim: true } }] },
          },
        },
      },
    });
    const failing = (model: object) => s.validateModelSync(model, 'X').map((e) => e.propertyNames[0]);
    expect(failing({ plain: '', trimmed: ' ', empty: '', both: ' ' })).toEqual(['plain', 'trimmed']);
    expect(failing({ plain: ' ', trimmed: 'a', empty: ' ', both: '' })).toEqual([]);
    expect(failing({})).toEqual(['plain', 'trimmed', 'empty', 'both']);
    expect(failing({ plain: 'a', trimmed: 'a', empty: [], both: 'a' })).toEqual(['empty']);
  });

  it('merges multiple metadata maps for the same model type', () => {
    const s = createValidationService({
      metadata: [{ X: { properties: { a: { required: true } } } }, [{ X: { properties: { a: { displayName: 'A' }, b: { required: true } } } }]],
    });
    expect(s.validateModelSync({}, 'X').map((e) => e.errorMessage)).toEqual(['A is required', 'b is required']);
  });

  it('turns exceptions in validators into validation errors', () => {
    const s = createValidationService({
      metadata: { X: { rules: ['boom'] } },
      validators: [syncValidator('boom', () => { throw new Error('kaboom'); })],
    });
    const [error] = s.validateModelSync({}, 'X');
    expect((error.context as unknown as { exception: Error }).exception.message).toBe('kaboom');
  });

  it('merges context from context providers and options', () => {
    const fn = vi.fn((_v: unknown, ctx: { tenant: string; user: string }) => ctx.tenant === 'acme' && ctx.user === 'bob');
    const s = createValidationService({
      metadata: { X: { properties: { a: { rules: ['ctx'] } } } },
      validators: [syncValidator('ctx', fn as never)],
      contextProviders: [{ contextFn: () => ({ tenant: 'acme' }) }],
    });
    expect(s.validateModelSync({ a: 1 }, 'X', { context: { user: 'bob' } })).toEqual([]);
  });

  it('exposes expression scope functions to conditions and expressions', () => {
    const s = createValidationService({
      metadata: { X: { properties: { code: { rules: [{ validator: 'expression', context: { expression: 'isKnown(value)' } }] } } } },
      expressionScope: { isKnown: (v: string) => v === 'A' },
    });
    expect(s.validateModelSync({ code: 'A' }, 'X')).toEqual([]);
    expect(s.validateModelSync({ code: 'B' }, 'X')).toHaveLength(1);
  });

  it('notifies modelValidated$', () => {
    const seen: number[] = [];
    const sub = service.modelValidated$.subscribe((e) => seen.push(e.validationErrors.length));
    service.validateModelSync({ ...validPerson, firstName: '' }, 'Person');
    sub.unsubscribe();
    expect(seen).toEqual([1]);
  });
});

describe('rules: the 0.4.0 metadata format', () => {
  const migrate = /'validators' is now 'rules' \(IdeaBlade Validation 0\.4\.0\); in a rule, 'name' is now 'validator'\. Open the metadata in IdeaBlade Validation Editor/;
  const load = (metadata: unknown) => () => createValidationService({ metadata: metadata as ModelValidationMetadataMap });
  const expectMigrationError = (metadata: unknown, where: string) => {
    expect(load(metadata)).toThrow(ValidationConfigurationError);
    expect(load(metadata)).toThrow(migrate);
    expect(load(metadata)).toThrow(where);
  };

  it('throws the migration error for metadata in the old format, saying where', () => {
    expectMigrationError({ global: { validators: ['breeze'] } }, `'global'`);
    expectMigrationError({ Order: { validators: ['required'] } }, `model type 'Order'`);
    expectMigrationError({ Order: { properties: { code: { validators: ['required'] } } } }, `model type 'Order', property 'code'`);
    expectMigrationError({ Order: { rules: [{ group: 'submit', validators: ['required'] }] } }, `model type 'Order', group 'submit'`);
    expectMigrationError({ Order: { rules: [{ name: 'expression', context: { expression: 'true' } }] } }, `model type 'Order', rule 'expression'`);
    expectMigrationError(
      { Order: { properties: { code: { rules: [{ group: 'submit', rules: [{ name: 'required' }] }] } } } },
      `model type 'Order', property 'code', group 'submit', rule 'required'`,
    );
    expectMigrationError({ global: { rules: [{ name: 'breeze' }] } }, `'global', rule 'breeze'`);
  });

  it('throws it when metadata in the old format is set or added later, and for a rule source', () => {
    const service = createValidationService();
    expect(() => service.validationMetadata.setMetadata({ Order: { validators: ['required'] } } as never)).toThrow(migrate);
    expect(() => service.validationMetadata.addMetadata({ Order: { rules: [{ name: 'required' }] } } as never)).toThrow(migrate);

    const oldSource: RuleSource = { getPropertyRules: () => ({ validators: ['required'] }) as never };
    const withSource = createValidationService({ metadata: { OrderEdit: { properties: { code: { from: 'Order' } } } }, ruleSources: [oldSource] });
    expect(() => withSource.validateModelSync({}, 'OrderEdit')).toThrow(/model type 'OrderEdit', property 'code'.*'validators' is now 'rules'/);
  });

  it('reads the new format, and still takes a bare validator name for a rule with its defaults', () => {
    const service = createValidationService({ metadata: { Order: { properties: { code: { rules: ['required', { validator: 'maxLength', context: { maxLength: 2 } }] } } } } });
    expect(service.validateModelSync({ code: '' }, 'Order').map((e) => e.key)).toEqual(['required_code']);
    expect(service.validateModelSync({ code: 'abc' }, 'Order').map((e) => e.key)).toEqual(['maxLength_code']);
  });

  it('throws for a rule that names no validator', () => {
    const service = createValidationService({ metadata: { Order: { rules: [{ id: 'X' } as never] } } });
    expect(() => service.validateModelSync({}, 'Order')).toThrow(/A rule of model type 'Order' names no validator/);
  });

  it('gives each model type its own RuleInfos, whose model is the model being validated, for global and inherited rules', () => {
    const service = createValidationService({
      metadata: [metadata, { EmployeeEdit: { properties: { firstName: { from: 'Employee' } } } }],
    });
    const person = service.validationMetadata.getModelMetadata('Person');
    const employee = service.validationMetadata.getModelMetadata('Employee');
    const edit = service.validationMetadata.getModelMetadata('EmployeeEdit');

    // The global HAS_ID rule: one RuleInfo per model type.
    const hasId = (rules: readonly RuleInfo[]) => rules.find((r) => r.id === 'HAS_ID')!;
    expect(hasId(person.rules).model).toBe(person);
    expect(hasId(employee.rules).model).toBe(employee);
    expect(hasId(employee.rules)).not.toBe(hasId(person.rules));
    expect(hasId(person.rules)).toBeInstanceOf(RuleInfo);
    expect(hasId(person.rules).property).toBeUndefined();

    // Person's firstName rules, inherited through extends and through from.
    const firstName = (model: typeof person) => model.getProperty('firstName')!;
    for (const model of [person, employee, edit]) {
      expect(firstName(model).model).toBe(model);
      expect(firstName(model).rules.map((r) => r.validator)).toEqual(['required', 'maxLength']);
      for (const rule of firstName(model).rules) {
        expect(rule.model).toBe(model);
        expect(rule.property).toBe(firstName(model));
      }
    }
    expect(firstName(employee).rules[0]).not.toBe(firstName(person).rules[0]);
    // Every model-level rule of Employee, including the global one, runs for Employee.
    expect(employee.rules.every((r) => r.model === employee)).toBe(true);
  });

  it('creates the validator of a RuleInfo once, from the factory with its validator name and async flag', () => {
    const sync = syncValidator('available', () => true);
    const async = asyncValidator('available', () => Promise.resolve(true));
    const service = createValidationService({
      metadata: { Account: { properties: { login: { rules: ['available', { validator: 'available', async: true, id: 'FREE', context: { messageTemplate: 'taken' } }] } } } },
      validators: [sync, async],
    });
    const [syncRule, asyncRule] = service.validationMetadata.getModelMetadata('Account').getProperty('login')!.rules;

    const validator = syncRule.getValidator();
    expect(validator.name).toBe('available');
    expect(validator.isAsync).toBe(false);
    expect(validator.rule).toBe(syncRule);
    expect(syncRule.getValidator()).toBe(validator);

    expect(asyncRule.validator).toBe('available');
    expect(asyncRule.async).toBe(true);
    expect(asyncRule.id).toBe('FREE');
    expect(asyncRule.getValidator().isAsync).toBe(true);
    expect(asyncRule.getValidator().rule).toBe(asyncRule);
    expect(asyncRule.getValidator().context?.messageTemplate).toBe('taken');
  });

  it('filters rules by their validator name, property and model', () => {
    const service = createValidationService({ metadata });
    const employee = { firstName: '', startDate: new Date(2024, 1, 1), endDate: new Date(2023, 1, 1) };
    const messages = (ruleFilter: RuleFilter) => service.validateModelSync(employee, 'Employee', { ruleFilter }).map((e) => e.errorMessage).sort();

    expect(messages(({ validator }) => validator !== 'expression')).toEqual(['Employee # is required', 'First name is required']);
    expect(messages(({ validator }) => validator === 'expression')).toEqual(['End must follow start', 'Missing id']);
    expect(messages(({ property }) => property?.propertyName === 'firstName')).toEqual(['First name is required']);
    expect(messages(({ model }) => model.modelType !== 'Employee')).toEqual([]);
    expect(messages((rule) => !rule.group)).toEqual(['End must follow start', 'First name is required', 'Missing id']);
  });
});

describe('ValidationService (async)', () => {
  const lookup = vi.fn((value: string) => of(value !== 'taken').pipe(delay(5)));
  const service = createValidationService({
    metadata: { User: { properties: { login: { required: true, rules: [{ validator: 'available', async: true }] } } } },
    validators: [asyncValidator('available', lookup, '%displayName% is taken')],
  });

  it('runs async validators once per subscription', async () => {
    lookup.mockClear();
    const errors = await firstValueFrom(service.validateModelAsync({ login: 'taken' }, 'User'));
    expect(errors.map((e) => e.errorMessage)).toEqual(['login is taken']);
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it('validateModelAsync runs sync and async validators', async () => {
    expect((await firstValueFrom(service.validateModelAsync({ login: '' }, 'User'))).map((e) => e.errorMessage)).toEqual(['login is required']);
  });

  it('runs every validator once in validate() and validateModelAsync()', async () => {
    const sync = vi.fn((v: string) => v !== 'x');
    const slow = vi.fn((v: string) => of(v !== 'y').pipe(delay(1)));
    const s = createValidationService({
      metadata: { X: { properties: { a: { rules: ['s', { validator: 'a', async: true }] } } } },
      validators: [syncValidator('s', sync), asyncValidator('a', slow)],
    });
    await lastValueFrom(s.validate({ a: 'x' }, 'X'));
    await firstValueFrom(s.validateModelAsync({ a: 'x' }, 'X'));
    expect(sync).toHaveBeenCalledTimes(2);
    expect(slow).toHaveBeenCalledTimes(2);
  });

  it('uses validateAsync of a sync validator instead of validate in the async path', async () => {
    const calls: string[] = [];
    const both: ValidatorFactory = {
      name: 'both',
      fn: (group, context) => {
        // The sync check fails, the full async check passes, so the result shows which one ran.
        const v = syncValidator('both', () => (calls.push('sync'), false), 'sync check').fn(group, context);
        v.validateAsync = () => (calls.push('async'), of(null).pipe(delay(1)));
        return v;
      },
    };
    const s = createValidationService({ metadata: { X: { rules: ['both'] } }, validators: [both] });
    expect(s.hasAsyncValidators('X')).toBe(true);

    expect(s.validateModelSync({}, 'X')).toHaveLength(1);
    expect(calls.splice(0)).toEqual(['sync']);

    expect(await firstValueFrom(s.validateModelAsync({}, 'X'))).toEqual([]);
    expect(calls.splice(0)).toEqual(['async']);

    // validate() shows the sync result while the async check runs
    const states = await lastValueFrom(s.validate({}, 'X').pipe(toArray()));
    expect(states.map((st) => [st.pending, st.errors.length])).toEqual([
      [true, 1],
      [false, 0],
    ]);
    expect(calls.splice(0)).toEqual(['sync', 'async']);
  });

  it('emits an empty array when there are no async validators', async () => {
    expect(await firstValueFrom(service.validateModelAsync({}, 'Other'))).toEqual([]);
  });

  it('validate() emits sync errors first and then the combined result', async () => {
    const states = await lastValueFrom(service.validate({ login: 'taken' }, 'User').pipe(toArray()));
    expect(states.map((s) => [s.pending, s.errors.length])).toEqual([
      [true, 0],
      [false, 1],
    ]);
  });

  it('accepts promises and treats rejections as failures', async () => {
    const s = createValidationService({
      metadata: { X: { properties: { a: { rules: [{ validator: 'p', async: true }], b: undefined } as never } } },
      validators: [asyncValidator('p', (v) => (v === 'bad' ? Promise.reject(new Error('down')) : Promise.resolve(true)))],
    });
    expect(await firstValueFrom(s.validateModelAsync({ a: 'ok' }, 'X'))).toEqual([]);
    expect(await firstValueFrom(s.validateModelAsync({ a: 'bad' }, 'X'))).toHaveLength(1);
  });

  it('times out slow async validators and continues without errors', async () => {
    const onAsyncTimeout = vi.fn();
    const s = createValidationService({
      metadata: { X: { properties: { a: { rules: [{ validator: 'slow', async: true }] } } } },
      validators: [asyncValidator('slow', () => of(false).pipe(delay(200)))],
      asyncTimeout: 20,
      onAsyncTimeout,
    });
    expect(await firstValueFrom(s.validateModelAsync({ a: 1 }, 'X'))).toEqual([]);
    expect(onAsyncTimeout).toHaveBeenCalledOnce();
  });

  it('emits the sync errors when async validators time out', async () => {
    const s = createValidationService({
      metadata: { X: { properties: { a: { required: true, rules: [{ validator: 'slow', async: true }] } } } },
      validators: [asyncValidator('slow', () => of(false).pipe(delay(200)))],
      asyncTimeout: 20,
    });
    expect((await firstValueFrom(s.validateModelAsync({ a: '' }, 'X'))).map((e) => e.key)).toEqual(['required_a']);
  });
});

describe('ValidationService (entity store)', () => {
  const md: ModelValidationMetadataMap = {
    Order: {
      condition: '!model.isArchived',
      properties: { number: { required: true, rules: ['unique'] } },
      rules: [
        {
          validator: 'expression',
          context: { expression: "store('OrderLine').some(l => l.orderId === model.id)", messageTemplate: 'Order %model.number% has no lines' },
        },
      ],
    },
    OrderLine: { condition: 'findEntity(model.orderId, "Order") != null' },
  };

  it('validates all entities and exposes store() and findEntity()', async () => {
    const service = createValidationService({ metadata: md });
    const entities: EntityInfo[] = [
      { entityType: 'Order', entity: { id: 1, number: 'A' } },
      { entityType: 'Order', entity: { id: 2, number: 'A' } },
      { entityType: 'Order', entity: { id: 3, number: '', isArchived: true } },
      { entityType: 'OrderLine', entity: { id: 10, orderId: 1 } },
    ];
    const result = await firstValueFrom(service.validateEntityStoreOneTime(entityStoreOf(entities)));
    expect(result.validationErrors.map((e) => e.errorMessage).sort()).toEqual([
      'Order A has no lines',
      'number must be unique',
      'number must be unique',
    ]);
  });

  it('re-validates when entities change, metadata changes or revalidate() is called', async () => {
    const service = createValidationService({ metadata: md });
    const entities$ = new BehaviorSubject<EntityInfo[]>([{ entityType: 'Order', entity: { id: 1, number: '' } }]);
    // coalesce: false so that each trigger causes its own run (by default this synchronous burst is one run).
    const results$ = service.validateEntityStore({ entities$ }, { coalesce: false }).pipe(take(4), toArray());
    const done = lastValueFrom(results$);
    entities$.next([{ entityType: 'Order', entity: { id: 1, number: 'X' } }, { entityType: 'OrderLine', entity: { orderId: 1 } }]);
    service.validationMetadata.setMetadata([]);
    service.revalidate();
    const results = await done;
    expect(results.map((r) => r.validationErrors.length)).toEqual([2, 0, 0, 0]);
  });

  it('re-validates when options.event$ emits', async () => {
    const service = createValidationService({ metadata: md });
    const event$ = new Subject<void>();
    const order = { id: 1, number: '' };
    const done = firstValueFrom(service.validateEntityStore(entityStoreOf([{ entityType: 'Order', entity: order }]), { event$ }).pipe(skip(1)));
    order.number = 'fixed';
    event$.next();
    expect((await done).validationErrors.map((e) => e.key)).toEqual(['expression']);
  });

  it('reports pending while async validators run, then their errors', async () => {
    const service = createValidationService({
      metadata: { Account: { properties: { login: { rules: [{ validator: 'available', async: true }] } } } },
      validators: [asyncValidator('available', () => of(false).pipe(delay(10)), '%displayName% is taken')],
    });
    const store = entityStoreOf([{ entityType: 'Account', entity: { login: 'taken' } }]);
    const results = await firstValueFrom(service.validateEntityStore(store).pipe(take(2), toArray()));
    expect(results.map((r) => [r.pending, r.validationErrors.length])).toEqual([
      [true, 0],
      [false, 1],
    ]);
  });

  it('validates the scope\'s store without arguments, follows setEntityStore, and is shared', async () => {
    const service = createValidationService({ metadata: md });
    expect(service.validateEntityStore()).toBe(service.validateEntityStore());

    const results: number[] = [];
    const sub = service.validateEntityStore().subscribe((r) => results.push(r.validationErrors.length));
    expect(results).toEqual([0]); // no store yet: no entities
    service.setEntityStore(entityStoreOf([{ entityType: 'Order', entity: { id: 1, number: '' } }]));
    service.setEntityStore(entityStoreOf([{ entityType: 'Order', entity: { id: 2, number: 'B' } }, { entityType: 'OrderLine', entity: { orderId: 2 } }]));
    service.setEntityStore(undefined);
    sub.unsubscribe();
    expect(results).toEqual([0, 2, 0, 0]);
  });
});

describe('error keys are unique per model', () => {
  const twoExpressions = (a: object, b: object): ModelValidationMetadataMap => ({
    Order: {
      rules: [
        { validator: 'expression', ...a, context: { expression: 'model.a', messageTemplate: 'A' } },
        { validator: 'expression', ...b, context: { expression: 'model.b', messageTemplate: 'B' } },
      ],
    },
  });

  it('rejects two model-level rules without an id, naming the key and both rules', () => {
    const service = createValidationService({ metadata: twoExpressions({}, {}) });
    expect(() => service.validateModelSync({}, 'Order')).toThrow(ValidationConfigurationError);
    expect(() => service.validateModelSync({}, 'Order')).toThrow(
      /Model type 'Order'.*'expression' \(model-level: 'expression', model-level: 'expression'\)/,
    );
    // Every way in is checked, not only validation.
    expect(() => service.hasAsyncValidators('Order')).toThrow(ValidationConfigurationError);
  });

  it('tells model-level rules apart by id, and property rules by group but not by id', () => {
    const withIds = createValidationService({ metadata: twoExpressions({ id: 'A' }, { id: 'B' }) });
    expect(withIds.validateModelSync({}, 'Order').map((e) => e.key)).toEqual(['expression_A', 'expression_B']);

    const propertyRules = (second: object): ModelValidationMetadataMap => ({
      Order: {
        properties: {
          code: {
            rules: [
              { validator: 'expression', id: 'X', context: { expression: 'model.code != 1' } },
              { validator: 'expression', context: { expression: 'model.code != 2' }, ...second },
            ],
          },
        },
      },
    });
    // The key of a property rule has no id: both are 'expression_code'.
    expect(() => createValidationService({ metadata: propertyRules({ id: 'Y' }) }).validateModelSync({}, 'Order')).toThrow(
      /'expression_code' \(property 'code': 'expression' \(id 'X'\), property 'code': 'expression' \(id 'Y'\)\)/,
    );
    // Another group is another key.
    const grouped = createValidationService({
      metadata: {
        Order: {
          properties: {
            code: {
              rules: [
                { validator: 'expression', context: { expression: 'model.code != 1' } },
                { group: 'submit', rules: [{ validator: 'expression', context: { expression: 'model.code != 2' } }] },
              ],
            },
          },
        },
      },
    });
    expect(grouped.validateModelSync({ code: 1 }, 'Order').map((e) => e.key)).toEqual(['expression_code']);
    expect(grouped.validateModelSync({ code: 2 }, 'Order').map((e) => e.key)).toEqual(['expression_submit_code']);
  });

  it('compares the rules as they run: merged maps, global rules, extends and from', () => {
    const required = { rules: ['required'] };
    // The same rule in two metadata maps, such as the server's and the client's.
    const merged = createValidationService({ metadata: [{ Order: { properties: { code: required } } }, { Order: { properties: { code: required } } }] });
    expect(() => merged.validateModelSync({}, 'Order')).toThrow(/'required_code'/);

    // A model's own rule repeating a global one.
    const hasId = { validator: 'expression', id: 'HAS_ID', context: { expression: 'model.id' } };
    const global = createValidationService({ metadata: { global: { rules: [hasId] }, Order: { rules: [hasId] } } });
    expect(() => global.validateModelSync({}, 'Order')).toThrow(/'expression_HAS_ID'/);

    // A derived type repeating its parent's property rule. The parent itself is fine.
    const extended = createValidationService({ metadata: { Order: { properties: { code: required } }, BigOrder: { extends: 'Order', properties: { code: required } } } });
    expect(() => extended.validateModelSync({}, 'BigOrder')).toThrow(/'required_code'/);
    expect(extended.validateModelSync({}, 'Order').map((e) => e.key)).toEqual(['required_code']);

    // A property repeating a rule it inherits with `from`. `required: true` is fine: it adds the rule only if missing.
    const from = (code: object) =>
      createValidationService({ metadata: { Order: { properties: { code: required } }, OrderEdit: { properties: { code: { from: 'Order', ...code } } } } });
    expect(() => from(required).validateModelSync({}, 'OrderEdit')).toThrow(/'required_code'/);
    expect(from({ required: true }).validateModelSync({}, 'OrderEdit').map((e) => e.key)).toEqual(['required_code']);
  });

  it('leaves two rules that both have a condition to the validation, which reports keys that do clash', () => {
    const rule = (condition?: string) => ({ validator: 'required', ...(condition ? { condition } : {}) });
    const metadata = (a?: string, b?: string): ModelValidationMetadataMap => ({ Order: { properties: { code: { rules: [rule(a), rule(b)] } } } });

    // A rule without a condition clashes whenever the other one applies.
    expect(() => createValidationService({ metadata: metadata(undefined, 'model.big') }).validateModelSync({}, 'Order')).toThrow(/'required_code'/);

    const onDuplicateErrorKey = vi.fn();
    const service = createValidationService({ metadata: metadata('model.big', '!model.small'), onDuplicateErrorKey });
    // Only one applies: one error, nothing to report.
    expect(service.validateModelSync({ big: true, small: true }, 'Order')).toHaveLength(1);
    expect(onDuplicateErrorKey).not.toHaveBeenCalled();
    // Both apply: two errors with one key.
    const model = { big: true, small: false };
    const errors = service.validateModelSync(model, 'Order');
    expect(errors.map((e) => e.key)).toEqual(['required_code', 'required_code']);
    expect(onDuplicateErrorKey).toHaveBeenCalledExactlyOnceWith({ model, modelType: 'Order', key: 'required_code', errors });
  });

  it('reports a key that a validator naming its own errors shares with a metadata rule, after async validation too', async () => {
    // Like 'breeze', this validator reports errors under keys of its own choosing, which the metadata cannot show.
    const named: ValidatorFactory = {
      name: 'named',
      fn: (group) => {
        const validator: Validator = {
          name: 'named',
          group,
          isAsync: false,
          validate: (_value, context) => new ValidationError('required_code', { ...context!, value: undefined, messageTemplate: 'Code is missing' } as never, validator),
        };
        return validator;
      },
    };
    const onDuplicateErrorKey = vi.fn();
    const service = createValidationService({
      metadata: { global: { rules: ['named'] }, Order: { properties: { code: { required: true } } } },
      validators: [named],
      onDuplicateErrorKey,
    });
    const errors = await firstValueFrom(service.validateModelAsync({}, 'Order'));
    expect(errors.map((e) => e.key)).toEqual(['required_code', 'required_code']);
    expect(onDuplicateErrorKey).toHaveBeenCalledOnce();
    expect(onDuplicateErrorKey.mock.calls[0][0]).toMatchObject({ modelType: 'Order', key: 'required_code' });
  });

  it('warns once per model type and key by default', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const rule = { validator: 'required', condition: 'true' };
      const service = createValidationService({ metadata: { WarnedOrder: { properties: { code: { rules: [rule, rule] } } } } });
      service.validateModelSync({}, 'WarnedOrder');
      service.validateModelSync({}, 'WarnedOrder');
      expect(warn).toHaveBeenCalledOnce();
      expect(warn.mock.calls[0][0]).toMatch(/2 errors about one 'WarnedOrder' share the key 'required_code'/);
    } finally {
      warn.mockRestore();
    }
  });

  it('checks again after the metadata changes', () => {
    const service = createValidationService({ metadata: twoExpressions({}, {}) });
    expect(() => service.validateModelSync({}, 'Order')).toThrow(ValidationConfigurationError);
    service.validationMetadata.setMetadata(twoExpressions({ id: 'A' }, { id: 'B' }));
    expect(service.validateModelSync({}, 'Order')).toHaveLength(2);
  });

  it('checks a type again when metadata added later gives it a clashing rule', () => {
    // Such as the server's metadata, added at sign-in, for a type the client's metadata already had.
    const service = createValidationService({ metadata: { Order: { properties: { code: { rules: ['required'] } } } } });
    expect(service.validateModelSync({}, 'Order').map((e) => e.key)).toEqual(['required_code']);
    service.validationMetadata.addMetadata({ Order: { properties: { code: { rules: ['required'] } } } });
    expect(() => service.validateModelSync({}, 'Order')).toThrow(/'required_code'/);
  });
});

describe('default validators', () => {
  const service = createValidationService({
    metadata: {
      T: {
        properties: {
          ssn: { rules: ['social'] },
          fein: { rules: ['fein'] },
          zip: { rules: ['zipCode'] },
          email: { rules: ['email'] },
          amount: { rules: ['currency'] },
          count: { rules: ['numeric'] },
          code: { rules: [{ validator: 'numeric', context: { allowLeadingZeros: true } }] },
          price: { rules: [{ validator: 'numeric', context: { allowDecimals: true } }] },
          int: { rules: ['integer'] },
          dob: { rules: [{ validator: 'dateRange', context: { minValue: 'now-150y', maxValue: 'today' } }] },
          when: { rules: ['date'] },
          end: { rules: [{ validator: 'compare', context: { other: 'start', op: '>=' } }] },
          state: { rules: [{ validator: 'invalidValues', context: { values: ['XX', '/^Z/'] } }] },
          color: { rules: [{ validator: 'validValues', context: { values: ['red', 'green'] } }] },
          sku: { rules: [{ validator: 'pattern', context: { expression: '^[A-Z]{3}-\\d+$' } }] },
          tags: { required: true, minLength: 1 },
        },
      },
    },
  });
  const keys = (model: Record<string, unknown>) => service.validateModelSync({ tags: ['a'], ...model }, 'T').map((e) => e.propertyNames[0]);

  it.each([
    ['ssn', '123-45-6789', true],
    ['ssn', '123456789', true],
    ['ssn', '123-45-6789x', false], // the original alternation regex accepted this
    ['ssn', 'x123456789', false],
    ['fein', '12-3456789', true],
    ['fein', '123456789', false],
    ['zip', '94612', true],
    ['zip', '94612-1234', true],
    ['zip', '9461', false],
    ['email', 'a.b+c@example.co.uk', true],
    ['email', 'not-an-email', false],
    ['amount', '1,234.56', true],
    ['amount', 12.5, true],
    ['amount', '12.345', false],
    ['count', '0', true],
    ['count', '10', true],
    ['count', '010', false],
    ['count', '1abc', false], // the original alternation regex accepted this
    ['count', 1.5, false],
    ['code', '007', true],
    ['price', '3.14', true],
    ['price', 3.14, true],
    ['int', -3, true],
    ['int', '2.5', false],
    ['dob', new Date(2000, 0, 1), true],
    ['dob', new Date(Date.now() + 86_400_000 * 2), false],
    ['when', new Date('invalid'), false],
    ['state', 'CA', true],
    ['state', 'XX', false],
    ['state', 'ZZ', false],
    ['color', 'red', true],
    ['color', 'blue', false],
    ['sku', 'ABC-12', true],
    ['sku', 'abc-12', false],
  ])('%s = %j → valid: %s', (property, value, valid) => {
    expect(keys({ [property]: value })).toEqual(valid ? [] : [property]);
  });

  it('compare uses the other property', () => {
    expect(keys({ start: 5, end: 4 })).toEqual(['end']);
    expect(keys({ start: new Date(2020, 0, 1), end: new Date(2021, 0, 1) })).toEqual([]);
  });

  it('required and minLength handle arrays', () => {
    expect(keys({ tags: [] })).toEqual(['tags']);
  });

  it('range formats bounds in messages', () => {
    const s = createValidationService({ metadata: { T: { properties: { n: { displayName: 'N', rules: [{ validator: 'range', context: { minValue: 1, maxValue: 5 } }] } } } } });
    expect(s.validateModelSync({ n: 9 }, 'T')[0].errorMessage).toBe('N must be between 1 and 5');
  });
});

describe('resolveBound', () => {
  const now = new Date(2024, 5, 15, 12, 30);
  it.each([
    [5, 5],
    ['5', 5],
    ['year', 2024],
    ['year+1', 2025],
    ['year-200', 2024 - 150],
  ])('%j → %j', (input, expected) => {
    expect(resolveBound(input, now)).toBe(expected);
  });

  it('resolves relative dates', () => {
    expect((resolveBound('now-18y', now) as Date).getFullYear()).toBe(2006);
    expect((resolveBound('Now-20', now) as Date).getFullYear()).toBe(2004);
    expect((resolveBound('today+1d', now) as Date).toISOString()).toBe(new Date(2024, 5, 16).toISOString());
    expect((resolveBound('now+2M', now) as Date).getMonth()).toBe(7);
    expect((resolveBound('now-30m', now) as Date).getMinutes()).toBe(0);
    expect((resolveBound('2024-01-31', now) as Date).getUTCDate()).toBe(31);
  });

  it('moves to the last day of a shorter month, like an expression duration and .NET', () => {
    const jan31 = new Date(2024, 0, 31, 9, 0);
    expect((resolveBound('today+1M', jan31) as Date).toISOString()).toBe(new Date(2024, 1, 29).toISOString());
    expect((resolveBound('now+1y', new Date(2024, 1, 29)) as Date).toISOString()).toBe(new Date(2025, 1, 28).toISOString());
  });
});
