//! Which computational components exist and which combinations run.
//!
//! The registry is an ordinary value built by [`register_components`]: no global
//! state, plugins or reflection. Components stay callable directly through their
//! typed APIs. This is unrelated to the engineering inventory under
//! `scripts/review/`.

mod catalog;
mod config;
mod descriptor;

use std::collections::BTreeMap;

pub use catalog::register_components;
pub use config::{ComponentConfig, ConversionSelection, Plan, PreparedPipeline};
pub use descriptor::{
    Capability, Category, ComponentDescriptor, ContractDescriptor, ParameterSpec,
};

#[derive(Debug, thiserror::Error)]
pub enum RegistryError {
    #[error("duplicate identifier {0}")]
    Duplicate(String),
    #[error("component {component} names unregistered contract {contract}")]
    UnknownContract { component: String, contract: String },
    #[error("unknown implementation {requested}; available: {available}")]
    UnknownImplementation {
        requested: String,
        available: String,
    },
    #[error("{component} implements contract revision {available}, not {requested}")]
    UnsupportedRevision {
        component: String,
        requested: u32,
        available: String,
    },
    #[error("{component} requires capability {capability:?}, which the records do not provide")]
    MissingCapability {
        component: String,
        capability: Capability,
    },
    #[error("incompatible representation: {0}")]
    Representation(String),
    #[error("parameter {name} = {value} is outside {min}..={max}")]
    ParameterRange {
        name: &'static str,
        value: u64,
        min: u64,
        max: u64,
    },
    #[error("missing instrument context: {0}")]
    MissingContext(String),
    #[error("unsupported execution mode: {0}")]
    UnsupportedMode(String),
    #[error("{0} is registered but no implementation is compiled into this executable")]
    NotCompiled(String),
    #[error("invalid component configuration: {0}")]
    Invalid(String),
}

#[derive(Debug, Default)]
pub struct Registry {
    contracts: BTreeMap<&'static str, ContractDescriptor>,
    components: BTreeMap<&'static str, ComponentDescriptor>,
}

impl Registry {
    /// A registry holding the built-in components.
    pub fn builtin() -> Result<Self, RegistryError> {
        let mut registry = Self::default();
        register_components(&mut registry)?;
        Ok(registry)
    }

    pub fn register_contract(&mut self, contract: ContractDescriptor) -> Result<(), RegistryError> {
        match self.contracts.insert(contract.id, contract) {
            Some(_) => Err(RegistryError::Duplicate(contract.id.into())),
            None => Ok(()),
        }
    }

    pub fn register(&mut self, component: ComponentDescriptor) -> Result<(), RegistryError> {
        if !self.contracts.contains_key(component.contract) {
            return Err(RegistryError::UnknownContract {
                component: component.id.into(),
                contract: component.contract.into(),
            });
        }
        if self.components.contains_key(component.id) {
            return Err(RegistryError::Duplicate(component.id.into()));
        }
        self.components.insert(component.id, component);
        Ok(())
    }

    pub fn contracts(&self) -> impl Iterator<Item = &ContractDescriptor> {
        self.contracts.values()
    }

    /// In identifier order.
    pub fn components(&self) -> impl Iterator<Item = &ComponentDescriptor> {
        self.components.values()
    }

    /// Look up `id`; the error lists the alternatives of the same namespace.
    pub fn get(&self, id: &str) -> Result<&ComponentDescriptor, RegistryError> {
        self.components.get(id).ok_or_else(|| {
            let namespace = id.split('.').next().unwrap_or(id);
            let mut available: Vec<_> = self
                .components
                .keys()
                .filter(|key| key.split('.').next() == Some(namespace))
                .copied()
                .collect();
            if available.is_empty() {
                available = self.components.keys().copied().collect();
            }
            RegistryError::UnknownImplementation {
                requested: id.into(),
                available: available.join(", "),
            }
        })
    }

    /// Check that records providing `provided` can feed the component.
    pub fn check_capabilities(
        &self,
        id: &str,
        provided: &[Capability],
    ) -> Result<(), RegistryError> {
        let component = self.get(id)?;
        match component
            .requires
            .iter()
            .find(|need| !provided.contains(need))
        {
            Some(&capability) => Err(RegistryError::MissingCapability {
                component: id.into(),
                capability,
            }),
            None => Ok(()),
        }
    }
}
